/**
 * AN ORDER, FILLED IN ON THE SITE WHILE THEY WATCH (src/sites/history, docs/site-portrait.md). Opened from the order card in
 * Talk or from a portrait (params: o, one option's token, checked again here).
 *
 * On a phone that draws a SiteView: what is being ordered, in a card at the top, and under it the site's own page, signed in
 * as them, where the step (src/sites/history/phone.ts orderStep) opens the restaurant, presses "Add" by each dish once and
 * then "View cart". They check the cart and press pay themselves. Back stops it at any moment.
 *
 * Anywhere else (the window, an older phone): the same card, and a button that opens the site at the restaurant, so the
 * list is in front of them while they add it.
 *
 * The page is the site's, so it is held to the site: the option's address must be https on that site, the site must be one
 * this server allows, and the SiteView may go nowhere else.
 */
import { siteName } from "../../../../sites/catalog.js";
import type { ActionRef, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { codMaxRupees, mayPlaceCod, siteAllowed } from "../../../../sites/gate.js";
import { capFor, checkoutShape } from "../../../../sites/history/checkout.js";
import { ORDER_SHAPE, orderStep } from "../../../../sites/history/phone.js";
import { itemWords, money } from "../../../../sites/history/portrait.js";
import { readOrderToken } from "../../../../sites/history/token.js";
import { SITES_API } from "../../sites.js";
import { kindOf } from "../../../../sites/history/kinds.js";
import type { OrderOption } from "../../../../sites/history/types.js";
import { READ_PAGE } from "../../../../sites/phone.js";
import { givenItems, orderId, workRead, type OrderRun } from "../../../../sites/history/work.js";
import { SITE_VIEW_WAIT } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, back, box, button, call, canSiteView, card, col, divider, emptyState, grow, icon, meta, page, row, SCREENS, seq, sitePage, siteView, text, when } from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { refresh, setState, toast } from "../bots/parts.js";
import { oops } from "../keybotParts.js";
import { loadDossier } from "./dossier.js";
import { whyLine } from "./orderCard.js";

/** The site as people say it ("Swiggy", "Amazon"), from the catalog. */

export { orderId } from "../../../../sites/history/work.js";

/** The card above the page: what goes in the cart, and the promise about paying. */
function summary(o: OrderOption, watching: boolean, words?: string): Node {
  const name = siteName(o.site);
  return card([
    row([
      box([icon(o.search ? "search" : "bag", { size: 18 })], { width: 32, height: 32, borderRadius: 16, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" }),
      col([
        text(o.search ? `Searching ${name}` : watching ? `Filling your cart on ${name}` : `Your order on ${name}`, { size: 11, weight: 600, color: C.meta, tracking: 0.4, lineHeight: 14 }),
        text(o.search ? `“${o.place}”` : o.place, { size: 17, weight: 600, lineHeight: 22, lines: 1 }),
        ...(o.items.length ? [meta(itemWords(o.items), { size: 13, lines: 2 })] : []),
      ], { gap: 2, flexShrink: 1, minWidth: 0 }),
      grow(),
      ...(o.total ? [text(`≈ ${money(o.total)}`, { size: 15, weight: 700, lineHeight: 20, lines: 1, style: { flexShrink: 0 } })] : []),
    ], { gap: 10, alignItems: "center" }),
    whyLine(words ?? (o.search ? "Pick what you like. I don't add anything I haven't seen you order." : watching
      ? `I'll open ${o.place}, add ${o.items.length === 1 ? "it" : `these ${o.items.length}`} and show you the cart. You pay.`
      : `Add ${o.items.length === 1 ? "it" : "these"} on ${name} and pay there.`)),
  ], { padding: 14, gap: 10 });
}

/** How they chose to pay, when the choice means something here: a phone that draws a site, and a thing to put in a cart. */
function payOf(ctx: BotsCtx, o: OrderOption): Pay | undefined {
  const pay = ctx.params.pay === "cod" || ctx.params.pay === "online" ? ctx.params.pay : undefined;
  return pay && ctx.client === "phone" && canSiteView(ctx) && kindOf(o.site).cart && !o.search && o.items.length ? pay : undefined;
}

/** What the order screen loads when a payment was chosen: where the site delivers, where its cart is, and the run. */
export interface OrderData { deliversTo?: string; cartUrl?: string; run?: OrderRun; lost?: boolean }

type Pay = "cod" | "online";

/** What the order is called when it is noted as placed: the dish's place, or the thing bought. */
const titleOf = (o: OrderOption): string => (kindOf(o.site).kind === "food" ? o.place : itemWords(o.items)).slice(0, 120);


/** What the order is at a glance, for the confirm card: the items, one to a line, each with its count. */
function itemLines(o: OrderOption): Node[] {
  return o.items.slice(0, 5).map((i) => text(i.qty > 1 ? `${i.qty} × ${i.name}` : i.name, { size: 15, lineHeight: 20, lines: 2 }));
}

/**
 * THE CONFIRM CARD for cash on delivery: what is ordered, how it is paid, where it goes, the most it may come to, and one
 * button. "Place this order" only when this person may have an order placed for them and there is a cap to hold it to;
 * otherwise "Get it ready", which takes the order as far as the last button and leaves that to them.
 */
function confirm(o: OrderOption, d: OrderData | undefined, o2: { name: string; cap: number | undefined; place: boolean }): Node {
  return card([
    text("BEFORE I START", { size: 11, weight: 600, color: C.meta, tracking: 0.4, lineHeight: 14 }),
    ...(o.items.length ? [col(itemLines(o), { gap: 4 })] : [text(o.place, { size: 15, lineHeight: 20 })]),
    divider(),
    row([icon("bag", { size: 16, color: C.meta }), text("Cash on delivery", { size: 14, weight: 600, lineHeight: 19 })], { gap: 8, alignItems: "center" }),
    meta(d?.deliversTo ? `Delivers to ${d.deliversTo}` : `To the address chosen on ${o2.name}`, { size: 13, lines: 2 }),
    ...(o2.cap !== undefined ? [meta(`Only if the total is ${money(o2.cap)} or less`, { size: 13, lines: 2 })] : []),
    button(o2.place ? "Place this order" : "Get it ready", setState("started", true), { kind: "primary", size: "lg", wide: true }),
    ...(o2.place ? [] : [meta("I'll choose cash on delivery and stop. You press Place order.", { size: 12, color: C.idle, lines: 2, align: "center" })]),
  ], { gap: 10 });
}

/** The order is over: noted in the site's "Done for you", and the screen says so and goes back. */
function placed(o: OrderOption, id: string, pay: Pay, name: string): ActionRef {
  const line = kindOf(o.site).kind === "food" ? itemWords(o.items) : name;
  return call("POST", `${SITES_API}/placed`, {
    site: o.site, ref: id, title: titleOf(o), line: line.slice(0, 160), ...(o.image ? { image: o.image } : {}), pay,
  }, {
    ok: seq(toast(`Order placed on ${name}`), { kind: "navigateBack" }, refresh),
    fail: oops(`Couldn't note that order here. It's still on ${name}.`),
  });
}

/**
 * THE ORDER, THROUGH THE CHECKOUT (src/sites/history/checkout.ts). Cash on delivery asks first, then the cart is filled and the
 * checkout taken as far as it may go; paying online goes at once and stops on the payment page, for them to pay. Either way
 * the site's own page is what is drawn, and Back stops it.
 */
function checkoutPage(ctx: BotsCtx, o: OrderOption, token: string, pay: Pay, d: OrderData | undefined): ScreenResponse {
  const name = siteName(o.site);
  const kind = kindOf(o.site);
  const id = orderId(token);
  const names = givenItems(o);
  const cap = capFor(o.price ?? o.total, codMaxRupees());
  const may = mayPlaceCod(ctx.user?.id ?? "") && cap !== undefined;
  const step = orderStep({ id, place: o.place, items: names, mode: kind.cart ?? "menu" });
  const shape = checkoutShape({ id, pay, items: names.length, ...(pay === "cod" && cap !== undefined ? { cap } : {}), place: pay === "cod" && may });
  const live = siteView({
    mode: "signin", url: o.url, site: o.site, name, hosts: [o.site],
    scripts: { shape, findLogin: step, read: READ_PAGE },
  }, { ctx, onComplete: placed(o, id, pay, name) });
  const browser: ActionRef = { kind: "openUrl", url: d?.cartUrl ?? `https://${o.site}/`, external: true } as ActionRef;
  const runningFoot = col([
    meta(pay === "cod" ? `This is ${name}'s own page, signed in as you. ${may ? "I place it only when the total is within what you confirmed." : "I stop before Place order."}` : `This is ${name}'s own page, signed in as you. I take you to the payment and you pay.`, { size: 12, color: C.idle, lines: 3, align: "center" }),
    ...(pay === "online" ? [button(`Open ${name} in your browser`, browser, { kind: "secondary", size: "md", icon: "link", wide: true })] : []),
  ], { gap: 10 });
  // The summary stays over the top; under it, before Start the cash-on-delivery check, after it the site's own page filling
  // the rest of the screen (kit sitePage).
  return sitePage(ctx, {
    title: o.place, keep: false, back: back(), state: { started: pay === "online" },
    top: [
      summary(o, true, pay === "cod"
        ? `I'll fill the cart on ${name}, choose cash on delivery and ${may ? "place the order" : "stop before Place order"}.`
        : `I'll fill the cart on ${name} and take you to the payment. You pay.`),
    ],
    fill: pay === "cod"
      ? [when({ falsy: "started" }, { type: "Screen", props: { paddingBottom: 24 }, style: { backgroundColor: C.paper, paddingHorizontal: 20 }, children: [confirm(o, d, { name, cap, place: may })] } as Node), when({ truthy: "started" }, live)]
      : [live],
    foot: [pay === "cod" ? when({ truthy: "started" }, runningFoot) : runningFoot],
  });
}

// ===================================================================== done for them, unseen (history/work.ts)

/**
 * A PHONE THAT CAN HAVE THE ORDER DONE FOR IT: it holds a site unseen and can be told "not yet" (SiteViewWait). Then the site
 * is never on the screen while X0 works; anywhere else the order is the site's page with X0 pressing through it.
 */
export const canWork = (ctx: BotsCtx): boolean => ctx.client === "phone" && canSiteView(ctx) && ctx.can.has(SITE_VIEW_WAIT);

const RUN_API = `${SITES_API}/order/run`;
const runPath = (id: string, what: string): string => `${RUN_API}/${encodeURIComponent(id)}/${what}`;

/** The steps, as the card lists them, and which are done. */
function runSteps(o: OrderOption, r: OrderRun, may: boolean): Array<{ words: string; done: boolean }> {
  const food = kindOf(o.site).kind === "food";
  const n = r.items.length;
  const past = (p: string): boolean => ["fill", "go", "addr", "cod"].indexOf(r.phase) > ["fill", "go", "addr", "cod"].indexOf(p) || r.placed || r.state === "placed" || r.state === "pay";
  const steps = [
    { words: food ? `Open ${o.place}` : `Find ${r.items[0] ?? o.place}`, done: r.added.length > 0 || past("fill") },
    { words: n === 1 ? "Add it to the cart" : `Add the ${n} items to the cart`, done: past("fill") },
    { words: "Go to checkout", done: past("go") },
    { words: "Choose your saved address", done: past("addr") },
  ];
  if (r.pay === "online") return [...steps, { words: "Open the payment for you", done: r.state === "pay" }];
  return [
    ...steps,
    { words: "Choose cash on delivery", done: r.placed || r.state === "placed" },
    { words: may ? "Place the order" : "Have it ready for you to place", done: r.state === "placed" },
  ];
}

function stepRow(words: string, done: boolean, now: boolean): Node {
  const mark = done
    ? box([icon("check", { size: 14, color: C.paper })], { width: 22, height: 22, borderRadius: 11, backgroundColor: C.ink, alignItems: "center", justifyContent: "center" })
    : box([], { width: 22, height: 22, borderRadius: 11, borderWidth: now ? 2 : 1, borderColor: now ? C.ink : C.line });
  return row([mark, text(words, { size: 15, lineHeight: 20, lines: 1, ...(done || now ? {} : { color: C.meta }), ...(now ? { weight: 600 } : {}) })], { gap: 12, alignItems: "center" });
}

/** The unseen stretch: the site, worked on where the last stretch stopped; what it did goes to the server, then the screen is drawn again. */
function stretchNode(ctx: BotsCtx, o: OrderOption, token: string, r: OrderRun, may: boolean, cap: number | undefined): Node {
  const kind = kindOf(o.site);
  // Filling the cart, or at checkout: one script a stretch, for the phone takes none over 20,000 characters (work.ts).
  const work = r.phase === "fill"
    ? { step: orderStep({ id: r.id, place: o.place, items: r.items, mode: kind.cart ?? "menu" }) }
    : { checkout: checkoutShape({ id: r.id, pay: r.pay, items: r.items.length, ...(r.pay === "cod" && cap !== undefined ? { cap } : {}), place: r.pay === "cod" && may && !!r.armed && !r.noPlace }) };
  const failed = call("POST", runPath(r.id, "failed"), undefined, { ok: refresh, fail: refresh });
  // After the first stretch the screen is "going" (`going=1`): from then on, an order this server has lost is never started again.
  const next: ActionRef = { kind: "navigate", screenId: SCREENS.siteOrder, params: { o: token, pay: r.pay, going: "1" }, replace: true } as ActionRef;
  return siteView({
    mode: "read", url: r.url, site: o.site, name: siteName(o.site), hosts: [o.site],
    scripts: { shape: ORDER_SHAPE, findLogin: NOTHING_TO_PRESS, read: workRead({ id: r.id, items: r.items, seed: r.seed, ...work }) },
  }, { ctx, onResult: { kind: "callEndpoint", method: "POST", path: runPath(r.id, "stretch"), body: "$event", onSuccess: next, onError: next } as ActionRef, onError: failed });
}

/** For a page shown to them as it is: never a sign-in, and nothing pressed. */
const NOTHING_TO_PRESS = "({ clicked: null })";

/** What is left for them, in a line, when the run has stopped short. */
function leftWords(r: OrderRun, name: string): string {
  const why = r.why;
  if (r.state === "pay") return `Your order is at ${name}'s payment. Choose how to pay and finish there.`;
  if (r.state === "late") return `I pressed Place order, and ${name} hasn't confirmed it yet. Check it there.`;
  if (r.state === "ready" && why === "ready") return `Everything is chosen. Press Place order on ${name} to finish.`;
  if (r.state === "ready" && why === "none") return `Your cart on ${name} is ready.`;
  if (why === "over") return `The total came to ${r.total ? money(r.total) : "more"}, more than this order was allowed. It's yours to decide on ${name}.`;
  if (why === "nocod") return `${name} doesn't offer cash on delivery for this. Choose how to pay there.`;
  if (why === "unsure") return `I couldn't be sure cash on delivery was chosen. Check it on ${name} and press Place order.`;
  if (why === "nototal") return `I couldn't read the total. Check it on ${name} and press Place order.`;
  if (why === "needsyou") return `${name} is asking for something only you can give. Finish it there.`;
  if (why === "partial") return `I couldn't find what you asked for on ${name}.`;
  return troubleWords(r, name);
}

/**
 * WHEN IT COULD NOT BE DONE, after it was tried again (work.ts MOST_TRIES): said kindly and plainly, what did not happen
 * first, never how it went wrong.
 */
function troubleWords(r: OrderRun, name: string): string {
  if (r.why === "partial" && !r.added.length) {
    const what = r.items.length === 1 ? r.items[0] : "what you asked for";
    return `${name} doesn't seem to have ${what} right now, so nothing was ordered.`;
  }
  return `We're having a little trouble with ${name} right now, so I couldn't finish this order. Nothing was ordered${r.added.length ? ", though a few things may be waiting in your cart" : ""}. Please try again in a bit.`;
}

/**
 * THE ORDER, DONE FOR THEM. The site is never shown while X0 works: what is being ordered, the steps with the ones done
 * ticked, and Stop. When it is over it says so; when something is left that only they can do, one button takes them to it,
 * and nothing else is asked of them.
 */
function runPage(ctx: BotsCtx, o: OrderOption, token: string, pay: Pay, r: OrderRun, d: OrderData | undefined): ScreenResponse {
  const name = siteName(o.site);
  const cap = capFor(o.price ?? o.total, codMaxRupees());
  const may = mayPlaceCod(ctx.user?.id ?? "") && cap !== undefined;
  const steps = runSteps(o, r, may);
  const first = steps.findIndex((x) => !x.done);
  const list = card(steps.map((x, i) => stepRow(x.words, x.done, r.state === "running" && i === first)), { gap: 12, padding: 16 });
  const show: ActionRef = { kind: "navigate", screenId: SCREENS.siteOrder, params: { o: token, pay, going: "1", show: "1" } } as ActionRef;
  const stop = call("POST", runPath(r.id, "stop"), undefined, { ok: refresh, fail: refresh });
  const where = pay === "cod"
    ? [d?.deliversTo ? `To ${d.deliversTo}` : "To your saved address", "Cash on delivery", ...(cap !== undefined ? [`Only if the total is ${money(cap)} or less`] : [])].join(" · ")
    : "You pay on the payment page, as yourself";
  const body: Node[] = [summary(o, true, where)];
  if (r.state === "running") {
    body.push(
      list,
      meta(`I'm doing this on ${name} for you. You don't need to do anything.`, { size: 13, color: C.idle, lines: 2, align: "center" }),
      button("Stop", stop, { kind: "quiet", size: "md", wide: true }),
      stretchNode(ctx, o, token, r, may, cap),
    );
  } else if (r.state === "placed") {
    body.push(card([
      row([box([icon("check", { size: 18, color: C.paper })], { width: 32, height: 32, borderRadius: 16, backgroundColor: C.ink, alignItems: "center", justifyContent: "center" }),
        text("Order placed", { size: 19, weight: 600, lineHeight: 24 })], { gap: 12, alignItems: "center" }),
      meta(`${name} has it${r.total ? `: ${money(r.total)}, cash on delivery` : ", cash on delivery"}. I'll keep an eye on it.`, { size: 14, lines: 3 }),
    ], { gap: 10, padding: 16 }), button("Done", { kind: "navigateBack" } as ActionRef, { kind: "primary", size: "lg", wide: true }));
  } else if (r.state === "missing") {
    const gone = r.missed.join(", ");
    body.push(card([
      text(`${gone} ${r.missed.length === 1 ? "isn't" : "aren't"} available right now`, { size: 17, weight: 600, lineHeight: 22, lines: 3 }),
      meta(`The rest is in your cart: ${r.added.join(", ")}.`, { size: 14, lines: 3 }),
    ], { gap: 8, padding: 16 }),
    button("Order the rest", call("POST", runPath(r.id, "without"), undefined, { ok: refresh, fail: refresh }), { kind: "primary", size: "lg", wide: true }),
    button("Stop", stop, { kind: "quiet", size: "md", wide: true }));
  } else if (r.state === "signin") {
    body.push(card([meta(`${name} asked you to sign in again. Sign in, then I'll carry on.`, { size: 14, lines: 3 })], { padding: 16 }),
      button(`Sign in to ${name}`, { kind: "navigate", screenId: SCREENS.sitePanel, params: { url: o.url } } as ActionRef, { kind: "primary", size: "lg", wide: true }),
      button("Carry on", call("POST", runPath(r.id, "again"), undefined, { ok: refresh, fail: refresh }), { kind: "secondary", size: "md", wide: true }));
  } else if (r.state === "stopped") {
    body.push(card([meta(`Stopped. Nothing was ordered. Anything already in your cart on ${name} stays there.`, { size: 14, lines: 3 })], { padding: 16 }),
      button("Done", { kind: "navigateBack" } as ActionRef, { kind: "primary", size: "lg", wide: true }));
  } else if (r.state === "stuck") {
    // Tried, and tried again: said kindly, and nothing asked of them. The site is there if they want to look.
    body.push(card([
      text("Sorry about this", { size: 17, weight: 600, lineHeight: 22 }),
      meta(troubleWords(r, name), { size: 14, lines: 5 }),
    ], { gap: 8, padding: 16 }),
    button("Done", { kind: "navigateBack" } as ActionRef, { kind: "primary", size: "lg", wide: true }),
    button(`Open ${name}`, show, { kind: "quiet", size: "md", wide: true }));
  } else {
    // Pay, ready, late: one thing left, and it is theirs. The site, as it is, one tap away.
    body.push(list, card([meta(leftWords(r, name), { size: 14, lines: 4 })], { padding: 16 }),
      button(r.state === "pay" ? `Pay on ${name}` : `Finish on ${name}`, show, { kind: "primary", size: "lg", wide: true }));
  }
  return page(ctx, { title: o.place, keep: false, back: back(), body });
}

/** The site as it is, for what is left to them: the whole screen, where the run stopped, nothing pressed. */
function showPage(ctx: BotsCtx, o: OrderOption, r: OrderRun): ScreenResponse {
  const name = siteName(o.site);
  return sitePage(ctx, {
    title: name, keep: false, back: back(),
    top: [meta(leftWords(r, name), { size: 13, lines: 2 })],
    fill: [siteView({ mode: "signin", url: r.url, site: o.site, name, hosts: [o.site], scripts: { shape: ORDER_SHAPE, findLogin: NOTHING_TO_PRESS, read: READ_PAGE } }, { ctx })],
  });
}

/** An order that was going and that this server no longer has: said plainly, and the site one tap away, never started again. */
function lostPage(ctx: BotsCtx, o: OrderOption, pay: Pay): ScreenResponse {
  const name = siteName(o.site);
  const lost: OrderRun = {
    id: "lost", site: o.site, pay, state: "stuck", why: "error", url: o.url, start: o.url, phase: "fill", placed: false,
    added: [], missed: [], items: [], seed: { order: "", co: "" }, stretches: 0, at: 0,
  };
  if (ctx.params.show === "1") return showPage(ctx, o, lost);
  return page(ctx, {
    title: o.place, keep: false, back: back(),
    body: [
      summary(o, false),
      card([
        text("Sorry about this", { size: 17, weight: 600, lineHeight: 22 }),
        meta(`Something went wrong on our side, so I stopped this order to be safe. Nothing more was added. You can check your cart on ${name}.`, { size: 14, lines: 4 }),
      ], { gap: 8, padding: 16 }),
      button(`Open ${name}`, { kind: "navigate", screenId: SCREENS.siteOrder, params: { o: String(ctx.params.o ?? ""), pay, going: "1", show: "1" } } as ActionRef, { kind: "primary", size: "lg", wide: true }),
    ],
  });
}

/** The run's shape as it came back from this server's own route; anything else is no run. */
function cleanRun(raw: unknown): OrderRun | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<OrderRun>;
  return typeof r.id === "string" && typeof r.state === "string" && typeof r.url === "string" && Array.isArray(r.items) && Array.isArray(r.added) && Array.isArray(r.missed) && r.seed
    ? r as OrderRun : undefined;
}

function orderPage(ctx: BotsCtx, d?: OrderData): ScreenResponse {
  const token = String(ctx.params.o ?? "");
  const o = readOrderToken(token)[0];
  if (!o || !siteAllowed(o.site)) {
    return page(ctx, { title: "Order", body: [emptyState({ title: "Couldn't open that order", body: "Ask Xobe again and I'll make a fresh one." })], back: back() });
  }
  const name = siteName(o.site);
  if (!canSiteView(ctx) || (ctx.params.pay && ctx.client !== "phone")) {
    // The window, or a phone that cannot hold a site: the list, and the site opened at the restaurant beside it.
    const go: ActionRef = { kind: "openUrl", url: o.url, external: true } as ActionRef;
    return page(ctx, {
      title: o.place,
      body: [
        summary(o, false),
        button(`Open ${name}`, go, { kind: "primary", size: "lg", icon: "link", wide: true }),
        meta(ctx.client === "desktop"
          ? `Filling the cart for you works in the X0 app on your phone, where you're signed in to ${name}.`
          : `Filling the cart for you needs a newer version of the app. Until then, this opens ${name} at the right place.`, { size: 12, color: C.idle, lines: 3, align: "center" }),
      ],
      back: back(),
    });
  }
  const kind = kindOf(o.site);
  const pay = payOf(ctx, o);
  if (pay && d?.lost) return lostPage(ctx, o, pay);
  if (pay && d?.run) return ctx.params.show === "1" ? showPage(ctx, o, d.run) : runPage(ctx, o, token, pay, d.run, d);
  if (pay) return checkoutPage(ctx, o, token, pay, d);
  const step = orderStep({ id: orderId(token), place: o.place, items: o.search || !kind.cart ? [] : o.items.map((i) => i.name), mode: kind.cart ?? "menu" });
  return sitePage(ctx, {
    title: o.place,
    // The page holds nothing secret, but it is one order for one moment: it is not kept to be drawn again from a cache.
    keep: false,
    top: [summary(o, !o.search)],
    fill: [
      siteView({
        mode: "signin", url: o.url, site: o.site, name, hosts: [o.site],
        scripts: { shape: ORDER_SHAPE, findLogin: step, read: READ_PAGE },
      }, { ctx }),
    ],
    foot: [meta(`This is ${name}'s own page, signed in as you. I never press pay.`, { size: 12, color: C.idle, lines: 2, align: "center" })],
    back: back(),
  });
}

export const orderScreens: BotsScreen[] = [
  screen<OrderData | undefined>({
    id: SCREENS.siteOrder,
    // Filling the cart is something done for them: noted for that site's "Done for you", once per order (its id is per day).
    load: async (ctx, deps) => {
      const token = String(ctx.params.o ?? "");
      const o = readOrderToken(token)[0];
      if (!o || o.search || !o.items.length || !canSiteView(ctx) || !kindOf(o.site).cart) return undefined;
      await deps.api("POST", `${SITES_API}/did`, {
        site: o.site, ref: orderId(token), title: `Filled your cart ${kindOf(o.site).kind === "food" ? "at" : "with"} ${kindOf(o.site).kind === "food" ? o.place : itemWords(o.items)}`,
        line: kindOf(o.site).kind === "food" ? itemWords(o.items) : siteName(o.site),
        ...(o.image ? { image: o.image } : {}),
      }).catch(() => undefined);
      const pay = payOf(ctx, o);
      if (!pay) return undefined;
      // Where it delivers, and where the site's own cart is: from what is known of the site (screens/sites/dossier.ts). And,
      // on a phone that can have it done for it, the order itself: started as the screen first opens, where it is after.
      const [view, got] = await Promise.all([
        loadDossier(deps, ctx.user?.id, o.site).then((x) => x?.dossier),
        canWork(ctx)
          ? deps.api<{ run?: unknown; lost?: boolean }>("POST", RUN_API, { o: token, pay, ...(ctx.params.going === "1" ? { resume: true } : {}) })
            .then((x) => (x?.lost === true ? "lost" as const : cleanRun(x?.run))).catch(() => undefined)
          : Promise.resolve(undefined),
      ]);
      if (got === "lost") return { lost: true };
      const run = got;
      if (run?.state === "placed") {
        const line = kindOf(o.site).kind === "food" ? itemWords(o.items) : siteName(o.site);
        await deps.api("POST", `${SITES_API}/placed`, {
          site: o.site, ref: run.id, title: titleOf(o), line: line.slice(0, 160), ...(o.image ? { image: o.image } : {}), pay,
        }).catch(() => undefined);
      }
      const cartUrl = view?.places?.find((p) => p.kind === "cart")?.url;
      const out: OrderData = { ...(view?.deliversTo ? { deliversTo: view.deliversTo } : {}), ...(cartUrl ? { cartUrl } : {}), ...(run ? { run } : {}) };
      return Object.keys(out).length ? out : undefined;
    },
    build: (ctx, d) => orderPage(ctx, d),
  }),
];
